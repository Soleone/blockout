#include "LevelDesignSwitch.h"

#include "Components/BoxComponent.h"
#include "Components/SceneComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "EngineUtils.h"
#include "LevelDesignDoor.h"
#include "UObject/ConstructorHelpers.h"

ALevelDesignSwitch::ALevelDesignSwitch()
{
	PrimaryActorTick.bCanEverTick = false;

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
}

void ALevelDesignSwitch::Rebuild()
{
	if (bIsTrigger)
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

void ALevelDesignSwitch::UpdateVisual()
{
	if (bIsTrigger)
	{
		HandleMesh->SetRelativeLocation(FVector(0.0f, bActivated ? -8.0f : 8.0f, 0.0f));
		HandleMesh->SetRelativeRotation(FRotator::ZeroRotator);
	}
	else
	{
		HandleMesh->SetRelativeLocation(FVector(0.0f, 0.0f, 105.0f));
		HandleMesh->SetRelativeRotation(FRotator(bActivated ? 35.0f : -35.0f, 0.0f, 0.0f));
	}
}

AActor* ALevelDesignSwitch::ResolveTarget() const
{
	if (TargetActor)
	{
		return TargetActor;
	}
	if (TargetActorLabel.IsEmpty() || !GetWorld())
	{
		return nullptr;
	}
	for (TActorIterator<AActor> It(GetWorld()); It; ++It)
	{
#if WITH_EDITOR
		if (It->GetActorLabel() == TargetActorLabel)
		{
			return *It;
		}
#endif
		if (It->GetName() == TargetActorLabel)
		{
			return *It;
		}
	}
	return nullptr;
}

bool ALevelDesignSwitch::Activate()
{
	if (bOneShot && bActivated)
	{
		return false;
	}

	bActivated = !bActivated;
	UpdateVisual();

	AActor* Target = ResolveTarget();
	if (!Target)
	{
		return true;
	}

	if (ALevelDesignDoor* Door = Cast<ALevelDesignDoor>(Target))
	{
		if (bOneShot)
		{
			Door->Open();
		}
		else
		{
			Door->Toggle();
		}
		return true;
	}

	// Generic fallback for custom game classes that expose a parameterless Open or Toggle UFUNCTION
	const FName FnName = bOneShot ? TEXT("Open") : TEXT("Toggle");
	if (UFunction* Fn = Target->FindFunction(FnName))
	{
		if (Fn->NumParms == 0)
		{
			Target->ProcessEvent(Fn, nullptr);
		}
	}
	return true;
}
