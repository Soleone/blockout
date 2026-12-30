#include "LevelDesignSwitch.h"

#include "Components/BoxComponent.h"
#include "Components/SceneComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "GameFramework/Pawn.h"
#include "UObject/ConstructorHelpers.h"

ALevelDesignSwitch::ALevelDesignSwitch()
{
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.bStartWithTickEnabled = false;

	Root = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
	SetRootComponent(Root);

	BaseMesh = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("BaseMesh"));
	BaseMesh->SetupAttachment(Root);
	BaseMesh->SetCollisionProfileName(TEXT("NoCollision"));

	HandleMesh = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("HandleMesh"));
	HandleMesh->SetupAttachment(Root);
	HandleMesh->SetMobility(EComponentMobility::Movable);
	HandleMesh->SetCollisionProfileName(TEXT("NoCollision"));

	static ConstructorHelpers::FObjectFinder<UStaticMesh> CubeFinder(TEXT("/Engine/BasicShapes/Cube.Cube"));
	if (CubeFinder.Succeeded())
	{
		BaseMesh->SetStaticMesh(CubeFinder.Object);
		HandleMesh->SetStaticMesh(CubeFinder.Object);
	}

	InteractTrigger = CreateDefaultSubobject<UBoxComponent>(TEXT("InteractTrigger"));
	InteractTrigger->SetupAttachment(Root);
	InteractTrigger->SetBoxExtent(FVector(120.0f, 120.0f, 130.0f));
	InteractTrigger->SetRelativeLocation(FVector(0.0f, 0.0f, 90.0f));
	InteractTrigger->SetCollisionProfileName(TEXT("OverlapAllDynamic"));
	InteractTrigger->SetGenerateOverlapEvents(true);
}

void ALevelDesignSwitch::OnConstruction(const FTransform& Transform)
{
	Super::OnConstruction(Transform);
	Rebuild();
}

void ALevelDesignSwitch::BeginPlay()
{
	Super::BeginPlay();
	UpdateVisual();
	if (bStepOn)
	{
		InteractTrigger->OnComponentBeginOverlap.AddDynamic(this, &ALevelDesignSwitch::OnStepIn);
		InteractTrigger->OnComponentEndOverlap.AddDynamic(this, &ALevelDesignSwitch::OnStepOut);
	}
}

void ALevelDesignSwitch::Rebuild()
{
	BaseMesh->SetVisibility(!bStepOn);
	HandleMesh->SetVisibility(!bInvisible);
	if (bStepOn)
	{
		// The capsule touches the box a body's radius before its middle is over it.
		constexpr float BodyRadius = 35.0f;
		const float Extent = FMath::Max(10.0f, Radius - BodyRadius);
		InteractTrigger->SetBoxExtent(FVector(Extent, Extent, 30.0f));
		InteractTrigger->SetRelativeLocation(FVector(0.0f, 0.0f, 30.0f));
		HandleMesh->SetRelativeScale3D(FVector(Radius / 50.0f, Radius / 50.0f, 0.08f));
	}
	else if (bIsTrigger)
	{
		// Small protruding loose brick on a wall
		BaseMesh->SetRelativeLocation(FVector(0.0f, 0.0f, 0.0f));
		BaseMesh->SetRelativeScale3D(FVector(0.32f, 0.20f, 0.16f));
		HandleMesh->SetRelativeScale3D(FVector(0.24f, 0.16f, 0.12f));
		InteractTrigger->SetRelativeLocation(FVector(0.0f, 0.0f, 0.0f));
	}
	else
	{
		// Floor-mounted lever pedestal and angled handle
		BaseMesh->SetRelativeLocation(FVector(0.0f, 0.0f, 45.0f));
		BaseMesh->SetRelativeScale3D(FVector(0.30f, 0.30f, 0.90f));
		HandleMesh->SetRelativeScale3D(FVector(0.10f, 0.10f, 0.85f));
		InteractTrigger->SetRelativeLocation(FVector(0.0f, 0.0f, 95.0f));
	}

	if (SwitchMaterial)
	{
		BaseMesh->SetMaterial(0, SwitchMaterial);
		HandleMesh->SetMaterial(0, SwitchMaterial);
	}
	UpdateVisual();
}

bool ALevelDesignSwitch::IsTargetOpen(AActor& Target) const
{
	return LevelDesign::IsOpen(Target).Get(Sent.FindRef(&Target));
}

bool ALevelDesignSwitch::IsOn() const
{
	for (const FLevelDesignAction& Action : Actions)
	{
		if (!Action.Target || IsTargetOpen(*Action.Target) != (Action.Move != ELevelDesignMove::Close))
		{
			return false;
		}
	}
	return Actions.Num() > 0;
}

bool ALevelDesignSwitch::HasEffect() const
{
	for (const FLevelDesignAction& Action : Actions)
	{
		if (Action.Target && (Action.Move == ELevelDesignMove::Toggle
			|| IsTargetOpen(*Action.Target) != (Action.Move == ELevelDesignMove::Open)))
		{
			return true;
		}
	}
	return false;
}

void ALevelDesignSwitch::UpdateVisual()
{
	const bool bOn = IsOn();
	if (bStepOn)
	{
		HandleMesh->SetRelativeLocation(FVector(0.0f, 0.0f, bOn ? -3.0f : 3.0f));
		HandleMesh->SetRelativeRotation(FRotator::ZeroRotator);
	}
	else if (bIsTrigger)
	{
		HandleMesh->SetRelativeLocation(FVector(0.0f, bOn ? -8.0f : 8.0f, 0.0f));
		HandleMesh->SetRelativeRotation(FRotator::ZeroRotator);
	}
	else
	{
		HandleMesh->SetRelativeLocation(FVector(0.0f, 0.0f, 105.0f));
		HandleMesh->SetRelativeRotation(FRotator(bOn ? 35.0f : -35.0f, 0.0f, 0.0f));
	}
}

bool ALevelDesignSwitch::Activate()
{
	for (const FLevelDesignAction& Need : Needs)
	{
		if (!Need.Target || IsTargetOpen(*Need.Target) != (Need.Move == ELevelDesignMove::Open))
		{
			return false;
		}
	}
	for (const FLevelDesignAction& Action : Actions)
	{
		if (!Action.Target)
		{
			continue;
		}
		const bool bOpen = Action.Move == ELevelDesignMove::Toggle
			? !IsTargetOpen(*Action.Target)
			: Action.Move == ELevelDesignMove::Open;
		if (LevelDesign::SetOpen(*Action.Target, bOpen))
		{
			Sent.Add(Action.Target.Get(), bOpen);
		}
		else
		{
			UE_LOG(LogTemp, Warning, TEXT("%s can't move %s: it has none of the functions a switch knows"),
				*GetName(), *Action.Target->GetName());
		}
	}
	UpdateVisual();
	return true;
}

void ALevelDesignSwitch::OnStepIn(UPrimitiveComponent* Overlapped, AActor* Other, UPrimitiveComponent* OtherComp,
	int32 BodyIndex, bool bFromSweep, const FHitResult& Hit)
{
	if (Cast<APawn>(Other))
	{
		bWaiting = true;
		SetActorTickEnabled(true);
	}
}

void ALevelDesignSwitch::OnStepOut(UPrimitiveComponent* Overlapped, AActor* Other, UPrimitiveComponent* OtherComp,
	int32 BodyIndex)
{
	if (Cast<APawn>(Other))
	{
		bWaiting = false;
		SetActorTickEnabled(false);
	}
}

void ALevelDesignSwitch::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	// Its needs can be met while someone is still standing on it.
	if (bWaiting && Activate())
	{
		bWaiting = false;
		SetActorTickEnabled(false);
	}
}
