#include "LevelDesignLift.h"

#include "Components/BoxComponent.h"
#include "Components/SceneComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "GameFramework/Pawn.h"
#include "UObject/ConstructorHelpers.h"

ALevelDesignLift::ALevelDesignLift()
{
	PrimaryActorTick.bCanEverTick = true;

	Root = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
	SetRootComponent(Root);

	PlatformRoot = CreateDefaultSubobject<USceneComponent>(TEXT("PlatformRoot"));
	PlatformRoot->SetupAttachment(Root);
	PlatformRoot->SetMobility(EComponentMobility::Movable);

	PlatformMesh = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("PlatformMesh"));
	PlatformMesh->SetupAttachment(PlatformRoot);
	PlatformMesh->SetMobility(EComponentMobility::Movable);
	PlatformMesh->SetCollisionProfileName(TEXT("BlockAll"));

	static ConstructorHelpers::FObjectFinder<UStaticMesh> CubeFinder(TEXT("/Engine/BasicShapes/Cube.Cube"));
	if (CubeFinder.Succeeded())
	{
		PlatformMesh->SetStaticMesh(CubeFinder.Object);
	}

	PlateTrigger = CreateDefaultSubobject<UBoxComponent>(TEXT("PlateTrigger"));
	PlateTrigger->SetupAttachment(PlatformRoot);
	PlateTrigger->SetCollisionProfileName(TEXT("OverlapAllDynamic"));
	PlateTrigger->SetGenerateOverlapEvents(true);

	BottomCallTrigger = CreateDefaultSubobject<UBoxComponent>(TEXT("BottomCallTrigger"));
	BottomCallTrigger->SetupAttachment(Root);
	BottomCallTrigger->SetCollisionProfileName(TEXT("OverlapAllDynamic"));
	BottomCallTrigger->SetGenerateOverlapEvents(true);

	TopCallTrigger = CreateDefaultSubobject<UBoxComponent>(TEXT("TopCallTrigger"));
	TopCallTrigger->SetupAttachment(Root);
	TopCallTrigger->SetCollisionProfileName(TEXT("OverlapAllDynamic"));
	TopCallTrigger->SetGenerateOverlapEvents(true);
}

void ALevelDesignLift::OnConstruction(const FTransform& Transform)
{
	Super::OnConstruction(Transform);
	Rebuild();
}

void ALevelDesignLift::BeginPlay()
{
	Super::BeginPlay();
	CurrentAlpha = bStartAtTop ? 1.0f : 0.0f;
	GoalAlpha = CurrentAlpha;
	UpdatePlatformTransform();

	PlateTrigger->OnComponentBeginOverlap.AddDynamic(this, &ALevelDesignLift::OnPlateBegin);
	PlateTrigger->OnComponentEndOverlap.AddDynamic(this, &ALevelDesignLift::OnPlateEnd);
}

void ALevelDesignLift::Rebuild()
{
	const FVector SafeSize(
		FMath::Max(100.0f, PlatformSize.X),
		FMath::Max(100.0f, PlatformSize.Y),
		FMath::Max(10.0f, PlatformSize.Z));

	PlatformMesh->SetRelativeLocation(FVector(0.0f, 0.0f, -SafeSize.Z * 0.5f));
	PlatformMesh->SetRelativeScale3D(SafeSize / 100.0f);
	if (PlatformMaterial)
	{
		PlatformMesh->SetMaterial(0, PlatformMaterial);
	}

	PlateTrigger->SetBoxExtent(FVector(SafeSize.X * 0.42f, SafeSize.Y * 0.42f, 95.0f));
	PlateTrigger->SetRelativeLocation(FVector(0.0f, 0.0f, 95.0f));

	const FVector CallExtent(SafeSize.X * 0.55f, SafeSize.Y * 0.55f, 110.0f);
	BottomCallTrigger->SetBoxExtent(CallExtent);
	BottomCallTrigger->SetRelativeLocation(FVector(0.0f, 0.0f, 110.0f));

	TopCallTrigger->SetBoxExtent(CallExtent);
	TopCallTrigger->SetRelativeLocation(TravelOffset + FVector(0.0f, 0.0f, 110.0f));

	CurrentAlpha = bStartAtTop ? 1.0f : 0.0f;
	GoalAlpha = CurrentAlpha;
	UpdatePlatformTransform();
}

void ALevelDesignLift::UpdatePlatformTransform()
{
	PlatformRoot->SetRelativeLocation(TravelOffset * CurrentAlpha);
}

void ALevelDesignLift::SendTo(float TargetAlpha)
{
	GoalAlpha = FMath::Clamp(TargetAlpha, 0.0f, 1.0f);
	bMoving = !FMath::IsNearlyEqual(CurrentAlpha, GoalAlpha, 0.001f);
	PlateCountdown = -1.0f;
}

void ALevelDesignLift::Toggle()
{
	SendTo(CurrentAlpha < 0.5f ? 1.0f : 0.0f);
}

void ALevelDesignLift::SetAlphaImmediate(float Alpha)
{
	CurrentAlpha = FMath::Clamp(Alpha, 0.0f, 1.0f);
	GoalAlpha = CurrentAlpha;
	bMoving = false;
	UpdatePlatformTransform();
}

void ALevelDesignLift::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);

	if (PlateCountdown > 0.0f)
	{
		PlateCountdown -= DeltaSeconds;
		if (PlateCountdown <= 0.0f)
		{
			PlateCountdown = -1.0f;
			if (bPlateOccupied && !bMoving)
			{
				bPlateRearmed = false;
				Toggle();
			}
		}
	}

	if (!bMoving)
	{
		return;
	}

	const float Dist = FMath::Max(1.0f, TravelOffset.Size());
	const float Step = (FMath::Max(30.0f, TravelSpeed) * DeltaSeconds) / Dist;
	CurrentAlpha = FMath::FInterpConstantTo(CurrentAlpha, GoalAlpha, 1.0f, Step);
	UpdatePlatformTransform();

	if (FMath::IsNearlyEqual(CurrentAlpha, GoalAlpha, 0.001f))
	{
		CurrentAlpha = GoalAlpha;
		bMoving = false;
		UpdatePlatformTransform();
	}
}

void ALevelDesignLift::OnPlateBegin(UPrimitiveComponent* Overlapped, AActor* Other, UPrimitiveComponent* OtherComp,
	int32 BodyIndex, bool bFromSweep, const FHitResult& Hit)
{
	if (!Cast<APawn>(Other))
	{
		return;
	}
	bPlateOccupied = true;
	if (!bMoving && bPlateRearmed)
	{
		PlateCountdown = FMath::Max(0.05f, PlateDelay);
	}
}

void ALevelDesignLift::OnPlateEnd(UPrimitiveComponent* Overlapped, AActor* Other, UPrimitiveComponent* OtherComp, int32 BodyIndex)
{
	if (!Cast<APawn>(Other))
	{
		return;
	}
	bPlateOccupied = false;
	bPlateRearmed = true;
	PlateCountdown = -1.0f;
}
